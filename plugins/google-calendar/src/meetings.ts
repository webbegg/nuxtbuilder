/** A calendar event that qualifies for alerts. */
export interface Meeting {
  id: string
  title: string
  /** Start and end, in milliseconds since the epoch (UTC). */
  start: number
  end: number
  organizer: string
  /** The Google Meet link or the first video conference entry point, if any. */
  videoUrl?: string
  /** The event's other `https:` links to join with, `videoUrl` left out (see `events.ts`). */
  links?: MeetingLink[]
  /** The event's description, as plain text. */
  description?: string
  /** The event's page in Google Calendar (`https:`). */
  calendarUrl?: string
  /** The event's color, or else its calendar's, as `#rrggbb`. */
  color?: string
  /** Set on Google's special events (out of office, working location, focus time). */
  special?: true
}

/** One more way to join a meeting: what the alert shows, and the `https:` URL it opens. */
export interface MeetingLink {
  label: string
  url: string
}

/**
 * The meetings the plugin alerts on. The main module re-plans its alerts on every change;
 * Google Calendar sync replaces the meetings with `replace` after each sync.
 */
export interface MeetingSet {
  current(): readonly Meeting[]
  /** Calls `listener` after every change, until the returned function is called. */
  onChange(listener: () => void): () => void
}

/** A meeting set kept in memory; `replace` swaps every meeting and notifies the listeners. */
export interface MutableMeetingSet extends MeetingSet {
  replace(meetings: readonly Meeting[]): void
}

export function createMeetingSet(initial: readonly Meeting[] = []): MutableMeetingSet {
  let meetings = [...initial]
  const listeners = new Set<() => void>()
  return {
    current: () => meetings,
    onChange(listener) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    replace(next) {
      meetings = [...next]
      for (const listener of [...listeners]) listener()
    }
  }
}

/** How long before its start a meeting starts to alert, unless Settings chose another lead. */
export const ALERT_LEAD_MS = 60_000

/**
 * Until when a meeting does not alert: `Infinity` once it is handled (joined or OK'd), the
 * snooze's end while it is snoozed, `undefined` otherwise.
 */
export type QuietUntil = (meeting: Meeting) => number | undefined

/** When a meeting starts alerting: `leadMs` before its start, or after its quiet time. */
const alertsFrom = (meeting: Meeting, quietUntil: QuietUntil, leadMs: number): number =>
  Math.max(meeting.start - leadMs, quietUntil(meeting) ?? -Infinity)

/** Whether the meeting alerts at `now`: from its alert time until its end, unless quiet. */
export function isDue(meeting: Meeting, now: number, quietUntil: QuietUntil, leadMs = ALERT_LEAD_MS): boolean {
  return now >= alertsFrom(meeting, quietUntil, leadMs) && now < meeting.end
}

/**
 * The next moment after `now` when the due meetings change: a meeting's alert time
 * (`leadMs` before its start, or the end of its snooze) or the end of a due meeting.
 * `undefined` when nothing changes any more.
 */
export function nextChangeAt(
  meetings: readonly Meeting[],
  now: number,
  quietUntil: QuietUntil,
  leadMs = ALERT_LEAD_MS
): number | undefined {
  let next: number | undefined
  for (const meeting of meetings) {
    const from = alertsFrom(meeting, quietUntil, leadMs)
    if (from >= meeting.end) continue
    const at = now < from ? from : now < meeting.end ? meeting.end : undefined
    if (at !== undefined && (next === undefined || at < next)) next = at
  }
  return next
}

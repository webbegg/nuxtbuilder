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

/** How long before its start a meeting starts to alert. */
export const ALERT_LEAD_MS = 60_000

/** Whether a meeting was already joined or dismissed. */
export type IsHandled = (meeting: Meeting) => boolean

/**
 * Whether `meeting` should be in the alert at `now`: from one minute before its start
 * until its end, unless it was already joined or dismissed (`isHandled`).
 */
export function isDue(meeting: Meeting, now: number, isHandled: IsHandled): boolean {
  return now >= meeting.start - ALERT_LEAD_MS && now < meeting.end && !isHandled(meeting)
}

/**
 * The next moment after `now` when the due meetings change: a meeting's alert time
 * (one minute before its start) or the end of a due meeting. `undefined` when nothing
 * changes any more.
 */
export function nextChangeAt(
  meetings: readonly Meeting[],
  now: number,
  isHandled: IsHandled
): number | undefined {
  let next: number | undefined
  for (const meeting of meetings) {
    if (isHandled(meeting)) continue
    const alertAt = meeting.start - ALERT_LEAD_MS
    const at = now < alertAt ? alertAt : now < meeting.end ? meeting.end : undefined
    if (at !== undefined && (next === undefined || at < next)) next = at
  }
  return next
}

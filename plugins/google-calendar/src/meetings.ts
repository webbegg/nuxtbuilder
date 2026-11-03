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
}

/** How long before its start a meeting starts to alert. */
export const ALERT_LEAD_MS = 60_000

/**
 * Whether `meeting` should be in the alert at `now`: from one minute before its start
 * until its end, unless it was already joined or dismissed (`handled`).
 */
export function isDue(meeting: Meeting, now: number, handled: ReadonlySet<string>): boolean {
  return now >= meeting.start - ALERT_LEAD_MS && now < meeting.end && !handled.has(meeting.id)
}

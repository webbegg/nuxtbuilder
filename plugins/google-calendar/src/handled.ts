import type { DesktopStorage } from '@nuxtbuilder/kit/main'
import type { Meeting } from './meetings'

/** The storage key of the handled meetings. */
const KEY = 'handled'

/**
 * What is remembered of a joined, OK'd or snoozed meeting: when it ends, when the record
 * goes at the latest, and for a snooze, until when (the record goes then too).
 */
interface HandledRecord {
  end: number
  until?: number
}

/**
 * The joined, OK'd and snoozed meetings, by meeting id, persisted in the plugin's storage
 * until each one ends (a snooze until it is over), so a restart does not alert them again
 * early. Handling a meeting is final: a handled meeting moved to another start does not
 * alert again, and its record follows the meeting's current end. A snooze keeps its time.
 */
export interface HandledMeetings {
  /** Reads the persisted records; an unreadable or unknown value counts as none. */
  load(): Promise<void>
  /** Until when `meeting` does not alert: `Infinity` when handled, a snooze's end, or none. */
  quietUntil(meeting: Meeting): number | undefined
  /** Remembers `meetings` as handled and persists the records. */
  add(meetings: readonly Meeting[]): Promise<void>
  /**
   * Remembers `meeting` as snoozed until `until` and persists the records; a snooze that
   * reaches the meeting's end handles it.
   */
  snooze(meeting: Meeting, until: number): Promise<void>
  /**
   * Follows each handled meeting's current end in `meetings`, drops the records of
   * meetings that ended by `now` and of snoozes over by `now`, and persists any change.
   */
  prune(meetings: readonly Meeting[], now: number): void
  /** The earliest record end or snooze end after `now`, when the next record is dropped. */
  nextExpiry(now: number): number | undefined
  /** Resolves once every write started so far has finished. */
  settled(): Promise<void>
}

export function createHandledMeetings(
  storage: DesktopStorage,
  log: Pick<Console, 'error'>
): HandledMeetings {
  const records = new Map<string, HandledRecord>()
  let writes: Promise<void> = Promise.resolve()

  // Writes go out in order (the host serializes them too), and a failure is only logged:
  // the records stay in memory, so this run still does not alert a handled meeting again.
  const persist = (): Promise<void> => {
    const value = Object.fromEntries(records)
    writes = writes.then(() =>
      storage.set(KEY, value).catch((error: unknown) => {
        log.error('[google-calendar] cannot save the handled meetings', error)
      })
    )
    return writes
  }

  return {
    async load() {
      let value: unknown
      try {
        value = await storage.get(KEY)
      } catch (error) {
        log.error('[google-calendar] cannot read the handled meetings', error)
        return
      }
      for (const [id, record] of Object.entries(isObject(value) ? value : {})) {
        if (isRecord(record)) records.set(id, recordOf(record.end, record.until))
      }
    },
    quietUntil(meeting) {
      const record = records.get(meeting.id)
      return record && (record.until ?? Infinity)
    },
    add(meetings) {
      for (const { id, end } of meetings) records.set(id, { end })
      return persist()
    },
    snooze(meeting, until) {
      records.set(meeting.id, recordOf(meeting.end, until < meeting.end ? until : undefined))
      return persist()
    },
    prune(meetings, now) {
      let changed = false
      for (const meeting of meetings) {
        const record = records.get(meeting.id)
        if (record && record.end !== meeting.end) {
          record.end = meeting.end
          changed = true
        }
      }
      for (const [id, record] of records) {
        if (record.end > now && (record.until === undefined || record.until > now)) continue
        records.delete(id)
        changed = true
      }
      if (changed) void persist()
    },
    nextExpiry(now) {
      let next: number | undefined
      for (const { end, until } of records.values()) {
        const at = Math.min(end, until ?? Infinity)
        if (at > now && (next === undefined || at < next)) next = at
      }
      return next
    },
    settled: () => writes
  }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const recordOf = (end: number, until: number | undefined): HandledRecord =>
  until === undefined ? { end } : { end, until }

const isRecord = (value: unknown): value is HandledRecord =>
  isObject(value) &&
  Number.isFinite(value.end) &&
  (value.until === undefined || Number.isFinite(value.until))

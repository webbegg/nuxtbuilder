import type { DesktopStorage } from '@nuxtbuilder/kit/main'
import type { Meeting } from './meetings'

/** The storage key of the handled meetings. */
const KEY = 'handled'

/** What is remembered of a joined or dismissed meeting: when it ends, when the record goes. */
interface HandledRecord {
  end: number
}

/**
 * The joined and dismissed meetings, by meeting id, persisted in the plugin's storage until
 * each one ends, so a restart does not alert them again. Handling a meeting is final: a
 * handled meeting moved to another start does not alert again, and its record follows the
 * meeting's current end.
 */
export interface HandledMeetings {
  /** Reads the persisted records; an unreadable or unknown value counts as none. */
  load(): Promise<void>
  has(meeting: Meeting): boolean
  /** Remembers `meetings` as handled and persists the records. */
  add(meetings: readonly Meeting[]): Promise<void>
  /**
   * Follows each handled meeting's current end in `meetings`, drops the records of
   * meetings that ended by `now` and persists any change.
   */
  prune(meetings: readonly Meeting[], now: number): void
  /** The earliest record end after `now`, when the next record is dropped. */
  nextEnd(now: number): number | undefined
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
        if (isRecord(record)) records.set(id, { end: record.end })
      }
    },
    has: (meeting) => records.has(meeting.id),
    add(meetings) {
      for (const { id, end } of meetings) records.set(id, { end })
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
        if (record.end > now) continue
        records.delete(id)
        changed = true
      }
      if (changed) void persist()
    },
    nextEnd(now) {
      let next: number | undefined
      for (const { end } of records.values()) {
        if (end > now && (next === undefined || end < next)) next = end
      }
      return next
    },
    settled: () => writes
  }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isRecord = (value: unknown): value is HandledRecord =>
  isObject(value) && Number.isFinite(value.end)

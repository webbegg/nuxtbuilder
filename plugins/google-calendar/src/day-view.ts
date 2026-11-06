import { startOfNextLocalDay, type AgendaTimedEvent, type TodayAgenda } from './agenda'

// How Indaface's Home lays out one day of the agenda (`TodayAgenda`): pure, so it is tested here
// and the components only render it. "Regular" events are the ones that are not Google's special
// events (out of office, working location, focus time).

const MINUTE = 60_000
const HOUR = 60 * MINUTE
/** The working hours free blocks are counted in, as hours of the local day. */
const WORK_FROM = 9
const WORK_TO = 18
const MIN_FREE = 30 * MINUTE

const regular = (event: AgendaTimedEvent) => !event.special

/** A band above the grid: an all-day event, or a special one that starts before or ends after the day. */
export interface Band {
  title: string
  /** How many events share this title and span ("Out of office ×2"). */
  count: number
  /** When it starts, if within the day. */
  from?: number
  /** When it ends, if within the day. */
  until?: number
}

export interface DayView {
  bands: Band[]
  /** The timed events the hour grid shows, in the agenda's order. */
  grid: AgendaTimedEvent[]
}

/** Splits the day that starts at `day` into bands and grid events. */
export function splitDay(agenda: TodayAgenda, day: number): DayView {
  const nextDay = startOfNextLocalDay(day)
  const crosses = (event: AgendaTimedEvent) => event.special && (event.start < day || event.end > nextDay)
  const spans: Omit<Band, 'count'>[] = [
    ...agenda.allDay.map(({ title }) => ({ title })),
    ...agenda.timed.filter(crosses).map(({ title, start, end }) => ({
      title,
      ...(start > day && { from: start }),
      ...(end < nextDay && { until: end })
    }))
  ]
  const bands = new Map<string, Band>()
  for (const span of spans) {
    const key = JSON.stringify([span.title, span.from, span.until])
    const band = bands.get(key)
    if (band) band.count += 1
    else bands.set(key, { ...span, count: 1 })
  }
  return { bands: [...bands.values()], grid: agenda.timed.filter((event) => !crosses(event)) }
}

export interface Placed {
  event: AgendaTimedEvent
  /** Its column, from 0, among `lanes` side by side. */
  lane: number
  lanes: number
}

/** Places events (sorted by start) in lanes, so the ones that overlap sit side by side. */
export function lanes(events: readonly AgendaTimedEvent[]): Placed[] {
  const placed: Placed[] = []
  let cluster: AgendaTimedEvent[] = []
  let clusterEnd = -Infinity
  const flush = () => {
    const laneEnds: number[] = []
    const inCluster = cluster.map((event) => {
      let lane = laneEnds.findIndex((end) => end <= event.start)
      if (lane === -1) lane = laneEnds.push(event.end) - 1
      else laneEnds[lane] = event.end
      return { event, lane }
    })
    for (const entry of inCluster) placed.push({ ...entry, lanes: laneEnds.length })
    cluster = []
  }
  for (const event of events) {
    if (event.start >= clusterEnd) {
      flush()
      clusterEnd = -Infinity
    }
    cluster.push(event)
    clusterEnd = Math.max(clusterEnd, event.end)
  }
  flush()
  return placed
}

export interface NowCard {
  /** The regular event under way, or else the next one. */
  hero?: AgendaTimedEvent
  /** The other regular events with the hero's status (under way, or starting with it). */
  alongside: AgendaTimedEvent[]
  /** The next regular event, when the hero is under way. */
  then?: AgendaTimedEvent
}

/** The Now / Next card of today's timed events. */
export function nowCard(timed: readonly AgendaTimedEvent[]): NowCard {
  const current = timed.filter((event) => regular(event) && event.status === 'now')
  const next = timed.filter((event) => regular(event) && event.status === 'next')
  const [hero, ...alongside] = current.length > 0 ? current : next
  return { hero, alongside, then: current.length > 0 ? next[0] : undefined }
}

/**
 * Whether every regular event has ended at `now`. On a day with only special events, whether they
 * all have, so today keeps showing them (focus time, out of office…); true on a day without events.
 */
export function isDayDone(timed: readonly AgendaTimedEvent[], now: number): boolean {
  const meetings = timed.filter(regular)
  return (meetings.length > 0 ? meetings : timed).every((event) => event.end <= now)
}

export interface DaySummary {
  /** Regular events. */
  meetings: number
  /** Their time within the day, overlaps merged. */
  inMeetings: number
  /** Their merged intervals within the day, for the day bar. */
  busy: [number, number][]
  /** Free blocks of 30 minutes or more between 9:00 and 18:00, from `from` on; special events are not free. */
  free: [number, number][]
  freeTotal: number
}

/** Merged intervals of `events`, clipped to the day `[day, nextDay)`. */
function merged(events: readonly AgendaTimedEvent[], day: number, nextDay: number): [number, number][] {
  const out: [number, number][] = []
  const clipped = events
    .map((event): [number, number] => [Math.max(event.start, day), Math.min(event.end, nextDay)])
    .filter(([start, end]) => end > start)
    .sort((a, b) => a[0] - b[0])
  for (const [start, end] of clipped) {
    const last = out.at(-1)
    if (last && start <= last[1]) last[1] = Math.max(last[1], end)
    else out.push([start, end])
  }
  return out
}

/** The day at a glance of the day that starts at `day`, free time counted from `from` on. */
export function daySummary(timed: readonly AgendaTimedEvent[], day: number, from: number): DaySummary {
  const nextDay = startOfNextLocalDay(day)
  const meetings = timed.filter(regular)
  const busy = merged(meetings, day, nextDay)
  const workFrom = new Date(day).setHours(WORK_FROM, 0, 0, 0)
  const workTo = new Date(day).setHours(WORK_TO, 0, 0, 0)
  const free: [number, number][] = []
  let cursor = Math.max(workFrom, from)
  for (const [start, end] of merged(timed, day, nextDay)) {
    if (start > cursor) free.push([cursor, Math.min(start, workTo)])
    cursor = Math.max(cursor, end)
  }
  if (cursor < workTo) free.push([cursor, workTo])
  const blocks = free.filter(([start, end]) => end - start >= MIN_FREE)
  return {
    meetings: meetings.length,
    inMeetings: busy.reduce((sum, [start, end]) => sum + end - start, 0),
    busy,
    free: blocks,
    freeTotal: blocks.reduce((sum, [start, end]) => sum + end - start, 0)
  }
}

/** The Home greeting for the local time of `now`. */
export function greeting(now: number): string {
  const hour = new Date(now).getHours()
  return hour >= 5 && hour < 12 ? 'Good morning' : hour >= 12 && hour < 18 ? 'Good afternoon' : 'Have a wonderful evening'
}

/**
 * Where `at` sits on the local day that starts at `day`, in clock hours (10:30 is 10.5), clipped to
 * 0..24. It reads the clock, not the time since midnight, so DST days place events on their hour.
 */
export function clockHour(at: number, day: number): number {
  if (at <= day) return 0
  if (at >= startOfNextLocalDay(day)) return 24
  const date = new Date(at)
  return date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600
}

/** The least height the hour grid draws an event at, in pixels, so a short one stays readable. */
export const MIN_EVENT_PX = 22
/** The space between a free spot and an event drawn taller than its time. */
const SPOT_GAP_PX = 2

/** Where the hour grid draws an event, given where a time sits on it (`top`, in pixels). */
export function eventBox(event: { start: number, end: number }, top: (at: number) => number): { top: number, height: number } {
  return { top: top(event.start) + 1, height: Math.max(MIN_EVENT_PX, top(event.end) - top(event.start) - 2) }
}

/** A free block of the day and where it sits on the hour grid, in pixels. */
export interface FreeSpot {
  start: number
  end: number
  top: number
  height: number
}

/**
 * Where the free blocks (`daySummary(...).free`) sit on the hour grid: each starts below the events
 * drawn before it, short ones included (drawn taller than their time), so nothing overlaps them.
 */
export function freeSpots(
  free: readonly [number, number][],
  drawn: readonly { start: number, end: number }[],
  top: (at: number) => number
): FreeSpot[] {
  return free.map(([start, end]) => {
    const below = drawn
      .filter((event) => event.end <= start)
      .map((event) => {
        const box = eventBox(event, top)
        return box.top + box.height + SPOT_GAP_PX
      })
    const spotTop = Math.max(top(start) + 1, ...below)
    return { start, end, top: spotTop, height: Math.max(0, top(end) - 1 - spotTop) }
  })
}

/** A duration as "45 min", "1 h" or "1 h 30 min", rounded to the minute (never negative). */
export function duration(ms: number): string {
  const minutes = Math.max(0, Math.round(ms / MINUTE))
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  if (hours === 0) return `${rest} min`
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`
}

export { HOUR, MINUTE }

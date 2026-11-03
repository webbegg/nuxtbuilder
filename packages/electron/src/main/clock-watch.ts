// Electron reports sleep and wake (`powerMonitor` `resume`) but has no event for a
// wall-clock or time zone change, so the host notices them itself by comparing clocks every
// few seconds, and runs the plugins' `onClockChange` hooks (see `startup.ts`).

/** How often the clocks are compared. */
export const CLOCK_CHECK_MS = 10_000

/** How far the wall clock may drift from the monotonic clock before it counts as changed. */
export const CLOCK_TOLERANCE_MS = 2_000

/** Where the time comes from, injected so tests can drive it by hand. */
export interface ClockSources {
  /** The wall clock, in milliseconds since the epoch (`Date.now`). */
  wallNow(): number
  /** A clock that only moves forward, whatever the wall clock does (`performance.now`). */
  monotonicNow(): number
  /** Names the current time zone and its offset; any change counts as a zone change. */
  timeZone(): string
  setInterval(fn: () => void, ms: number): unknown
  clearInterval(interval: unknown): void
}

/** The real clocks, interval and time zone. */
export const systemClockSources: ClockSources = {
  wallNow: () => Date.now(),
  monotonicNow: () => performance.now(),
  timeZone: () =>
    `${Intl.DateTimeFormat().resolvedOptions().timeZone} ${new Date().getTimezoneOffset()}`,
  setInterval: (fn, ms) => setInterval(fn, ms),
  clearInterval: (interval) => clearInterval(interval as ReturnType<typeof setInterval>)
}

/**
 * Calls `onChange` when the wall clock is set (by the user or by network time) or the
 * time zone changes, until the returned function is called. Every `CLOCK_CHECK_MS` it
 * compares how far the wall clock moved with how far the monotonic clock moved; a
 * difference above `CLOCK_TOLERANCE_MS` is a change. Sleep can look like a change too,
 * when the monotonic clock stops during sleep, which only means one more re-plan.
 */
export function watchClockChanges(
  onChange: () => void,
  sources: ClockSources = systemClockSources
): () => void {
  let wall = sources.wallNow()
  let monotonic = sources.monotonicNow()
  let zone = sources.timeZone()

  const interval = sources.setInterval(() => {
    const nextWall = sources.wallNow()
    const nextMonotonic = sources.monotonicNow()
    const nextZone = sources.timeZone()
    const drift = nextWall - wall - (nextMonotonic - monotonic)
    const changed = Math.abs(drift) > CLOCK_TOLERANCE_MS || nextZone !== zone
    wall = nextWall
    monotonic = nextMonotonic
    zone = nextZone
    if (changed) onChange()
  }, CLOCK_CHECK_MS)

  return () => sources.clearInterval(interval)
}

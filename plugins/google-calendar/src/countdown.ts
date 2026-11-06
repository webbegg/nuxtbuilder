// Shared by the alert page and its tests: keep it free of `nuxt` and Electron imports.

const SECOND = 1000
const MINUTE = 60 * SECOND

const count = (value: number, unit: string): string => `${value} ${unit}${value === 1 ? '' : 's'}`

/**
 * What the alert says of a meeting's start at `now` (milliseconds since the epoch): the
 * seconds left in its last minute, else the minutes left (rounded up), then how long ago it
 * started (rounded down), then that it ended.
 */
export function countdown(start: number, end: number, now: number): string {
  if (now >= end) return 'The event has ended'
  const left = start - now
  if (left > MINUTE) return `The event will start in ${count(Math.ceil(left / MINUTE), 'minute')}`
  if (left > 0) return `The event will start in ${count(Math.ceil(left / SECOND), 'second')}`
  const ago = Math.floor(-left / MINUTE)
  return ago === 0 ? 'The event has just started' : `The event started ${count(ago, 'minute')} ago`
}

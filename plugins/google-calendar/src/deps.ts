/** Timer functions, injected so tests can run on a fake clock. */
export interface Timers {
  setTimeout(fn: () => void, ms: number): unknown
  clearTimeout(timer: unknown): void
}

/** What the plugin takes from the process it runs in, injected so tests can fake it. */
export interface RuntimeDeps {
  /** The wall clock, in milliseconds since the epoch. */
  now: () => number
  /** Runs the plugin's timers (the next alert time, the next sync). */
  timers: Timers
  /** Where failures (saving handled meetings, syncing, signing in from the tray) are reported. */
  log: Pick<Console, 'error'>
  /** Reaches Google's token, revoke and calendar endpoints. */
  fetch: typeof fetch
}

import type { DesktopTimers } from '@nuxtbuilder/kit/main'

/** What the plugin takes from the process it runs in, injected so tests can fake it. */
export interface RuntimeDeps {
  /** The wall clock, in milliseconds since the epoch. */
  now: () => number
  /** Runs the plugin's timers (the next alert time, the next sync). */
  timers: DesktopTimers
  /** Where failures (saving handled meetings, syncing, signing in from the tray) are reported. */
  log: Pick<Console, 'error'>
  /** Reaches Google's token, revoke and calendar endpoints. */
  fetch: typeof fetch
}

// Shared by the main module and the alert page: keep it free of `nuxt` and Electron imports.

/** The page the alert window shows (added by module.ts with `ctx.addAlertPage('alert', ...)`). */
export const ALERT_ROUTE = '/google-calendar/alert'

/** The plugin's IPC channels, all declared in module.ts. */
export const CHANNELS = {
  /** Answers the alert page with the current `AlertData`. */
  alert: 'plugin:google-calendar:alert',
  /** Joins one listed meeting by id: opens its video link and marks it handled. */
  join: 'plugin:google-calendar:join',
  /** Marks every listed meeting handled and closes the alert. */
  dismiss: 'plugin:google-calendar:dismiss'
} as const

/** One meeting as the alert page shows it. The video link stays in the main process. */
export interface AlertMeeting {
  id: string
  title: string
  /** Start time, in milliseconds since the epoch (UTC). */
  start: number
  organizer: string
  /** Whether the meeting has a video link, so the page offers Join. */
  joinable: boolean
}

/** What the alert window lists. */
export interface AlertData {
  meetings: AlertMeeting[]
}

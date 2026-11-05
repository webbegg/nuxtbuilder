// Shared by the main module and the alert page: keep it free of `nuxt` and Electron imports.

/** The page the alert window shows (added by module.ts with `ctx.addAlertPage('alert', ...)`). */
export const ALERT_ROUTE = '/google-calendar/alert'

/** The plugin's IPC channels, all declared in module.ts. */
export const CHANNELS = {
  /** Answers the alert page with the current `AlertData`. */
  alert: 'plugin:google-calendar:alert',
  /**
   * Joins one listed meeting by id: opens its video link, or the link at the given index of
   * its `links`, and marks it handled.
   */
  join: 'plugin:google-calendar:join',
  /** Opens one listed meeting's page in Google Calendar, by id. */
  openCalendar: 'plugin:google-calendar:open-calendar',
  /** Marks every listed meeting handled and closes the alert. */
  dismiss: 'plugin:google-calendar:dismiss'
} as const

/** One meeting as the alert page shows it. Its links' URLs stay in the main process. */
export interface AlertMeeting {
  id: string
  title: string
  /** Start and end times, in milliseconds since the epoch (UTC). */
  start: number
  end: number
  organizer: string
  /** Whether the meeting has a video link, so the page offers Join. */
  joinable: boolean
  /** The labels of its other links to join with; Join sends the index of the chosen one. */
  links: string[]
  /** Whether it has a page in Google Calendar, so the page offers to open it. */
  calendarLink: boolean
  /** Its notes, as plain text. */
  description?: string
  /** Its color, or else its calendar's, as `#rrggbb`. */
  color?: string
}

/** What the alert window lists. */
export interface AlertData {
  meetings: AlertMeeting[]
}

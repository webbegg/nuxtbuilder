// How the plugin reminds the user of a meeting (Settings → Notifications): an OS notification
// some minutes before it starts, and how long before it the fullscreen alert opens. The channels
// and the settings' parser, shared by the main module and the Settings section.

export const REMINDER_CHANNELS = {
  /** Answers the `ReminderSettings`. */
  settings: 'plugin:google-calendar:reminder-settings',
  /** Saves `ReminderSettings`; answers them. */
  setSettings: 'plugin:google-calendar:set-reminder-settings'
} as const

/** How many minutes before a meeting its notification can show. */
export const REMINDER_MINUTES = [1, 5, 10, 15, 30] as const

/** How many minutes before a meeting its fullscreen alert can open; 0 is at its start. */
export const ALERT_LEAD_MINUTES = [0, 1, 2, 5, 10] as const

export type ReminderMinutes = (typeof REMINDER_MINUTES)[number]
export type AlertLeadMinutes = (typeof ALERT_LEAD_MINUTES)[number]

export interface ReminderSettings {
  /** Whether a notification shows before each meeting. */
  notify: boolean
  /** How many minutes before the meeting it shows. */
  notifyMinutes: ReminderMinutes
  /** How many minutes before the meeting the fullscreen alert opens. */
  alertMinutes: AlertLeadMinutes
}

/** No notification; the alert one minute before, as it always opened. */
export const DEFAULT_REMINDER_SETTINGS: ReminderSettings = { notify: false, notifyMinutes: 5, alertMinutes: 1 }

const oneOf = <T extends number>(choices: readonly T[], value: unknown): value is T =>
  (choices as readonly unknown[]).includes(value)

/** Saved settings as the main module reads them: each unreadable value is its default. */
export function parseReminderSettings(value: unknown): ReminderSettings {
  const saved = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>
  return {
    notify: typeof saved.notify === 'boolean' ? saved.notify : DEFAULT_REMINDER_SETTINGS.notify,
    notifyMinutes: oneOf(REMINDER_MINUTES, saved.notifyMinutes) ? saved.notifyMinutes : DEFAULT_REMINDER_SETTINGS.notifyMinutes,
    alertMinutes: oneOf(ALERT_LEAD_MINUTES, saved.alertMinutes) ? saved.alertMinutes : DEFAULT_REMINDER_SETTINGS.alertMinutes
  }
}

/** What is wrong with settings sent to be saved; `undefined` when they can be saved. */
export function reminderSettingsProblem(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return 'The reminder settings must be an object.'
  const { notify, notifyMinutes, alertMinutes } = value as Record<string, unknown>
  if (typeof notify !== 'boolean') return 'The meeting notification switch must be true or false.'
  if (!oneOf(REMINDER_MINUTES, notifyMinutes)) return `The notification minutes must be one of ${REMINDER_MINUTES.join(', ')}.`
  if (!oneOf(ALERT_LEAD_MINUTES, alertMinutes)) return `The alert minutes must be one of ${ALERT_LEAD_MINUTES.join(', ')}.`
  return undefined
}

/** The notification's text for a meeting that starts in `ms`, to the nearest minute. */
export function startsIn(ms: number): string {
  const minutes = Math.round(ms / 60_000)
  if (minutes <= 0) return 'Starts now'
  return `Starts in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`
}

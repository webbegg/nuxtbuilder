import { describe, expect, it } from 'vitest'
import { ALERT_LEAD_MINUTES, DEFAULT_REMINDER_SETTINGS, REMINDER_MINUTES, parseReminderSettings, reminderSettingsProblem, startsIn } from './reminders'

describe('meeting reminder settings', () => {
  it('offers the minutes of the prototype, and alert leads that include today’s one minute', () => {
    expect(REMINDER_MINUTES).toEqual([1, 5, 10, 15, 30])
    expect(ALERT_LEAD_MINUTES).toContain(1)
    expect(DEFAULT_REMINDER_SETTINGS).toEqual({ notify: false, notifyMinutes: 5, alertMinutes: 1 })
  })

  it('reads nothing saved as the defaults, and each unreadable value as its default', () => {
    expect(parseReminderSettings(undefined)).toEqual(DEFAULT_REMINDER_SETTINGS)
    expect(parseReminderSettings({ notify: true, notifyMinutes: 7, alertMinutes: 5 })).toEqual({
      notify: true,
      notifyMinutes: 5,
      alertMinutes: 5
    })
  })

  it('names what is wrong with settings that cannot be saved', () => {
    expect(reminderSettingsProblem({ notify: true, notifyMinutes: 10, alertMinutes: 2 })).toBeUndefined()
    expect(reminderSettingsProblem(null)).toBe('The reminder settings must be an object.')
    expect(reminderSettingsProblem({ notify: 'yes', notifyMinutes: 10, alertMinutes: 1 })).toBe(
      'The meeting notification switch must be true or false.'
    )
    expect(reminderSettingsProblem({ notify: true, notifyMinutes: 7, alertMinutes: 1 })).toBe(
      'The notification minutes must be one of 1, 5, 10, 15, 30.'
    )
    expect(reminderSettingsProblem({ notify: true, notifyMinutes: 5, alertMinutes: 3 })).toBe(
      `The alert minutes must be one of ${ALERT_LEAD_MINUTES.join(', ')}.`
    )
  })

  it('says how soon a meeting starts, to the nearest minute', () => {
    expect(startsIn(5 * 60_000)).toBe('Starts in 5 minutes')
    expect(startsIn(61_000)).toBe('Starts in 1 minute')
    expect(startsIn(20_000)).toBe('Starts now')
  })
})

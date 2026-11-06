import { describe, expect, it } from 'vitest'
import {
  DEFAULT_NOTIFICATION_SETTINGS,
  JIRA_CHANNELS,
  newTicketsJql,
  notificationSettingsProblem,
  parseNotificationSettings
} from './jira'

describe('the Jira notification settings', () => {
  it('declares the channels that read and change them', () => {
    expect(JIRA_CHANNELS.notificationSettings).toBe('plugin:jira:notification-settings')
    expect(JIRA_CHANNELS.setNotificationSettings).toBe('plugin:jira:set-notification-settings')
  })

  it('are off, for the tickets assigned to the user, until the user changes them', () => {
    expect(DEFAULT_NOTIFICATION_SETTINGS).toEqual({ newTickets: false, scope: 'assigned' })
    expect(parseNotificationSettings(undefined)).toEqual(DEFAULT_NOTIFICATION_SETTINGS)
  })

  it('keep the valid stored fields and default the rest', () => {
    expect(parseNotificationSettings({ newTickets: true, scope: 'watched' })).toEqual({ newTickets: true, scope: 'watched' })
    expect(parseNotificationSettings({ newTickets: 'yes', scope: 'everything' })).toEqual(DEFAULT_NOTIFICATION_SETTINGS)
  })

  it('accept only a boolean switch and a known scope from the renderer', () => {
    expect(notificationSettingsProblem({ newTickets: true, scope: 'projects' })).toBeUndefined()
    expect(notificationSettingsProblem(null)).toBe('The notification settings must be an object.')
    expect(notificationSettingsProblem({ newTickets: 1, scope: 'assigned' })).toBe('The new-tickets switch must be true or false.')
    expect(notificationSettingsProblem({ newTickets: true, scope: 'all' })).toBe(
      'The scope must be one of assigned, projects, watched.'
    )
  })
})

describe('newTicketsJql', () => {
  it('searches the open tickets of the scope, the newest first', () => {
    expect(newTicketsJql('assigned', [])).toBe('assignee = currentUser() AND statusCategory != Done ORDER BY created DESC')
    expect(newTicketsJql('watched', [])).toBe('watcher = currentUser() AND statusCategory != Done ORDER BY created DESC')
  })

  it('searches the projects of the tickets assigned to the user, and nothing without one', () => {
    expect(newTicketsJql('projects', ['IND', 'OPS'])).toBe(
      'project in ("IND", "OPS") AND statusCategory != Done ORDER BY created DESC'
    )
    expect(newTicketsJql('projects', [])).toBeUndefined()
  })

  it('leaves out a project key that is not one', () => {
    expect(newTicketsJql('projects', ['IND', 'X") OR ("1'])).toBe(
      'project in ("IND") AND statusCategory != Done ORDER BY created DESC'
    )
  })
})

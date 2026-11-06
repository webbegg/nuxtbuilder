import { defineDesktopPlugin } from '@nuxtbuilder/kit'
import { ACCOUNT_CHANNELS, CLIENT_CHANNELS } from './account'
import { AGENDA_CHANNELS } from './agenda'
import { CHANNELS } from './alert'
import { CALENDAR_CHANNELS } from './calendars'
import type { GoogleCalendarOptions } from './options'
import { REMINDER_CHANNELS } from './reminders'

// Alerts you one minute before a meeting starts, in an always-on-top window. The meetings
// are synced from the signed-in Google account's selected calendars (see `sync.ts`). The app
// sets the OAuth client in its `nuxt.config` under `googleCalendar` (see `options.ts`).
export default defineDesktopPlugin<GoogleCalendarOptions>({
  meta: {
    id: 'google-calendar',
    url: import.meta.url
  },

  main: {
    entry: './main.ts',
    channels: [
      REMINDER_CHANNELS.settings,
      REMINDER_CHANNELS.setSettings,
      CHANNELS.alert,
      CHANNELS.join,
      CHANNELS.openCalendar,
      CHANNELS.dismiss,
      CHANNELS.snooze,
      CHANNELS.test,
      AGENDA_CHANNELS.today,
      AGENDA_CHANNELS.tomorrow,
      AGENDA_CHANNELS.join,
      CALENDAR_CHANNELS.calendars,
      CALENDAR_CHANNELS.select,
      CALENDAR_CHANNELS.specialEvents,
      CALENDAR_CHANNELS.setSpecialEvents,
      ACCOUNT_CHANNELS.account,
      ACCOUNT_CHANNELS.signIn,
      ACCOUNT_CHANNELS.signOut,
      CLIENT_CHANNELS.client,
      CLIENT_CHANNELS.setClient
    ]
  },

  setup(_options, _nuxt, ctx) {
    // The alert window's page, `ALERT_ROUTE` (/google-calendar/alert): no app shell.
    ctx.addAlertPage('alert', './runtime/pages/alert.vue')

    // The Google account in Settings → General: its email with Sign out, or Sign in, and the
    // calendars whose events alert and show in the agenda.
    ctx.addGeneralSettingsSection('./runtime/settings/GeneralSection.vue')

    // Meeting reminders in Settings → Notifications: an OS notification some minutes before each
    // meeting, and how long before it the fullscreen alert opens.
    ctx.addSettingsSection('notifications', './runtime/settings/NotificationsSection.vue')

    // components/Agenda.vue becomes <GoogleCalendarAgenda>: today's events, for an app page.
    ctx.addComponentsDir('./runtime/components')
  }
})

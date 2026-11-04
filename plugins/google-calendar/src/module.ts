import { defineDesktopPlugin } from '@nuxtbuilder/kit'
import { ACCOUNT_CHANNELS } from './account'
import { AGENDA_CHANNELS } from './agenda'
import { CHANNELS } from './alert'
import type { GoogleCalendarOptions } from './options'

// Alerts you one minute before a meeting starts, in an always-on-top window. The meetings
// are synced from the signed-in Google account's primary calendar (see `sync.ts`). The app
// sets the OAuth client in its `nuxt.config` under `googleCalendar` (see `options.ts`).
export default defineDesktopPlugin<GoogleCalendarOptions>({
  meta: {
    id: 'google-calendar',
    url: import.meta.url
  },

  main: {
    entry: './main.ts',
    channels: [
      CHANNELS.alert,
      CHANNELS.join,
      CHANNELS.dismiss,
      AGENDA_CHANNELS.today,
      AGENDA_CHANNELS.join,
      ACCOUNT_CHANNELS.account,
      ACCOUNT_CHANNELS.signIn,
      ACCOUNT_CHANNELS.signOut
    ]
  },

  setup(_options, _nuxt, ctx) {
    // The alert window's page, `ALERT_ROUTE` (/google-calendar/alert): no app shell.
    ctx.addAlertPage('alert', './runtime/pages/alert.vue')

    // The Google account in Settings → General: its email with Sign out, or Sign in.
    ctx.addGeneralSettingsSection('./runtime/settings/GeneralSection.vue')

    // components/Agenda.vue becomes <GoogleCalendarAgenda>: today's events, for an app page.
    ctx.addComponentsDir('./runtime/components')
  }
})

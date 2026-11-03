import { extendPages } from 'nuxt/kit'
import { defineDesktopPlugin } from '@nuxtbuilder/kit'
import { ACCOUNT_CHANNELS } from './account'
import { ALERT_ROUTE, CHANNELS } from './alert'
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
      ACCOUNT_CHANNELS.account,
      ACCOUNT_CHANNELS.signIn,
      ACCOUNT_CHANNELS.signOut
    ]
  },

  setup(_options, _nuxt, ctx) {
    // The alert window's page: no app shell (it is not a window of the app's own).
    extendPages((pages) => {
      pages.push({
        name: 'google-calendar-alert',
        path: ALERT_ROUTE,
        file: ctx.resolve('./runtime/pages/alert.vue'),
        meta: { shell: false }
      })
    })

    // The Google account in Settings → General: its email with Sign out, or Sign in.
    ctx.addGeneralSettingsSection('./runtime/settings/GeneralSection.vue')
  }
})

import { defineDesktopPlugin } from '@nuxtbuilder/kit'
import { ACCOUNT_CHANNELS } from './account'
import { CHANNELS } from './alert'

// Alerts you one minute before a meeting starts, in an always-on-top window. The meetings
// are synced from the signed-in Google account's primary calendar (see `sync.ts`).
export default defineDesktopPlugin({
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
    // The alert window's page, `ALERT_ROUTE` (/google-calendar/alert): no app shell.
    ctx.addAlertPage('alert', './runtime/pages/alert.vue')

    // The Google account in Settings → General: its email with Sign out, or Sign in.
    ctx.addGeneralSettingsSection('./runtime/settings/GeneralSection.vue')
  }
})

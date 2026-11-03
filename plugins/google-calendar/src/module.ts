import { extendPages } from 'nuxt/kit'
import { defineDesktopPlugin } from '@nuxtbuilder/kit'
import { ALERT_ROUTE, CHANNELS } from './alert'

// Alerts you one minute before a meeting starts, in an always-on-top window. The meetings
// come from a local, in-memory meeting set for now; Google Calendar sync replaces it.
export default defineDesktopPlugin({
  meta: {
    id: 'google-calendar',
    url: import.meta.url
  },

  main: {
    entry: './main.ts',
    channels: [CHANNELS.alert, CHANNELS.join, CHANNELS.dismiss]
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
  }
})
